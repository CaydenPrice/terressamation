import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Layers,
  LayoutGrid,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { WorkflowTemplate } from '../../shared/types';
import { describeNode, getNodeType } from '../../shared/catalog';
import { AppShell } from '../components/AppShell';
import { MiniFlow } from '../components/home/MiniFlow';
import { TemplateCard } from '../components/home/TemplateCard';
import { IconForName } from '../components/home/icons';
import { useAppStore } from '../store/appStore';
import '../styles/home.css';

function searchText(template: WorkflowTemplate): string {
  return [
    template.name,
    template.description,
    template.category,
    ...(template.prompts ?? []),
    ...template.nodes.map((node) => `${node.name} ${getNodeType(node.type)?.label ?? ''} ${node.type}`),
  ]
    .join(' ')
    .toLowerCase();
}

function openTemplateModal(template: WorkflowTemplate) {
  return template;
}

export function Templates() {
  const navigate = useNavigate();
  const templates = useAppStore((state) => state.templates);
  const createWorkflow = useAppStore((state) => state.createWorkflow);
  const toast = useAppStore((state) => state.toast);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [usingId, setUsingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<WorkflowTemplate | null>(null);

  const categories = useMemo(() => {
    const seen: string[] = [];
    for (const template of templates) {
      if (!seen.includes(template.category)) seen.push(template.category);
    }
    return ['All', ...seen];
  }, [templates]);

  const filtered = useMemo(() => {
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .map((term) => term.trim())
      .filter(Boolean);
    return templates.filter((template) => {
      if (category !== 'All' && template.category !== category) return false;
      if (terms.length === 0) return true;
      const haystack = searchText(template);
      return terms.every((term) => haystack.includes(term));
    });
  }, [templates, query, category]);

  const hasFilters = query.trim().length > 0 || category !== 'All';

  useEffect(() => {
    if (!preview) return undefined;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreview(null);
    };
    document.addEventListener('keydown', handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [preview]);

  async function handleUse(template: WorkflowTemplate) {
    if (usingId) return;
    setUsingId(template.id);
    const workflow = await createWorkflow({ templateId: template.id });
    setUsingId(null);
    if (workflow) {
      setPreview(null);
      toast(`Started from ${template.name}. Every node is yours to edit.`, 'success');
      navigate(`/workflows/${workflow.id}`);
    }
  }

  function clearFilters() {
    setQuery('');
    setCategory('All');
  }

  const previewFlowNodes = preview?.nodes.filter((node) => node.type !== 'core.note') ?? [];
  const previewNodeCount = previewFlowNodes.length;
  const previewNoteCount = (preview?.nodes.length ?? 0) - previewNodeCount;

  return (
    <AppShell active="templates">
      <div className="home-page tpl-page">
        <header className="tpl-hero">
          <div className="tpl-hero-copy">
            <p className="hero-eyebrow">
              <span className="hero-eyebrow-mark" aria-hidden="true" />
              Template gallery
            </p>
            <h1 className="tpl-hero-title">
              Start with a blueprint.
              <br />
              <em>
                <span className="hero-hl">Make it yours.</span>
              </em>
            </h1>
            <p className="tpl-hero-sub">
              New here? Start with a guided tutorial. Or open a production-minded blueprint for real
              work: sales, support, research, marketing, finance, and the everyday glue in between.
              Open one, rewire it, run it free.
            </p>
          </div>

          <aside className="tpl-hero-card" aria-label="Gallery at a glance">
            <div className="tpl-hero-stack" aria-hidden="true">
              {templates.slice(0, 4).map((template, index) => (
                <span
                  key={template.id}
                  className={`tpl-stack-tile accent-${template.accent}`}
                  style={{ zIndex: 4 - index, transform: `translate(${index * 13}px, ${index * 7}px) rotate(${index % 2 === 0 ? -3 : 2}deg)` }}
                >
                  <IconForName name={template.icon} size={19} strokeWidth={2.2} />
                </span>
              ))}
            </div>
            <div className="tpl-hero-facts">
              <p>
                <strong>{templates.length}</strong> ready-to-run blueprints
              </p>
              <p>
                <strong>{new Set(templates.flatMap((template) => template.nodes.map((node) => node.type))).size}</strong> node types put to work
              </p>
              <p>
                <strong>$0</strong> to open, edit, and run
              </p>
            </div>
          </aside>
        </header>

        <section className="tpl-toolbar" aria-label="Filter templates">
          <div className="tpl-search">
            <Search size={18} strokeWidth={2.2} className="tpl-search-icon" aria-hidden="true" />
            <label className="sr-only" htmlFor="tpl-search-input">
              Search templates
            </label>
            <input
              id="tpl-search-input"
              type="search"
              className="tpl-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by task, tool, or category…"
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                className="tpl-search-clear"
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={15} strokeWidth={2.4} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="tpl-filters" role="group" aria-label="Filter by category">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                className={`tpl-filter ${category === item ? 'is-active' : ''}`.trim()}
                onClick={() => setCategory(item)}
                aria-pressed={category === item}
              >
                {item === 'All' ? <LayoutGrid size={14} strokeWidth={2.2} aria-hidden="true" /> : null}
                {item}
              </button>
            ))}
          </div>
        </section>

        <div className="tpl-result-bar" aria-live="polite">
          <span>
            Showing <strong>{filtered.length}</strong> of {templates.length} blueprint
            {templates.length === 1 ? '' : 's'}
            {category !== 'All' ? (
              <>
                {' '}
                in <span className="tpl-result-cat">{category}</span>
              </>
            ) : null}
          </span>
          {hasFilters ? (
            <button type="button" className="tpl-clear-filters" onClick={clearFilters}>
              Clear filters
              <X size={13} strokeWidth={2.5} aria-hidden="true" />
            </button>
          ) : (
            <span className="tpl-result-tip">
              <Sparkles size={14} strokeWidth={2.2} aria-hidden="true" />
              Every template runs right away with Demo AI
            </span>
          )}
        </div>

        {filtered.length > 0 ? (
          <div className="tpl-grid tpl-grid--gallery">
            {filtered.map((template) => (
              <TemplateCard
                key={template.id}
                template={template}
                using={usingId === template.id}
                onUse={(item) => void handleUse(item)}
                onPreview={(item) => setPreview(openTemplateModal(item))}
              />
            ))}
          </div>
        ) : (
          <div className="tpl-empty">
            <span className="tpl-empty-icon" aria-hidden="true">
              <Search size={26} strokeWidth={1.9} />
            </span>
            <h2>No blueprint matches that yet.</h2>
            <p>Try a broader word, switch category, or start from a blank canvas instead.</p>
            <div className="tpl-empty-actions">
              <button type="button" className="d-btn d-btn--primary" onClick={clearFilters}>
                Clear filters
              </button>
              <button
                type="button"
                className="d-btn d-btn--ghost"
                onClick={() => {
                  setPreview(null);
                  void (async () => {
                    if (usingId) return;
                    setUsingId('__blank__');
                    const workflow = await createWorkflow({ name: 'Untitled workflow' });
                    setUsingId(null);
                    if (workflow) navigate(`/workflows/${workflow.id}`);
                  })();
                }}
                disabled={usingId !== null}
              >
                {usingId === '__blank__' ? (
                  <Loader2 className="tpl-spin" size={16} strokeWidth={2.4} aria-hidden="true" />
                ) : null}
                Start blank
              </button>
            </div>
          </div>
        )}

        <section className="tpl-footnote" aria-label="About templates">
          <div className="tpl-footnote-item">
            <span className="tpl-footnote-icon" aria-hidden="true">
              <Layers size={18} strokeWidth={2.2} />
            </span>
            <div>
              <strong>Open format, no lock-in</strong>
              <p>Every blueprint becomes a normal workflow with editable nodes and plain JSON.</p>
            </div>
          </div>
          <div className="tpl-footnote-item">
            <span className="tpl-footnote-icon" aria-hidden="true">
              <Sparkles size={18} strokeWidth={2.2} />
            </span>
            <div>
              <strong>Demo AI included</strong>
              <p>Sample prompts work offline. Switch any AI node to Ollama or your own API key.</p>
            </div>
          </div>
          <div className="tpl-footnote-item">
            <span className="tpl-footnote-icon" aria-hidden="true">
              <Check size={18} strokeWidth={2.4} />
            </span>
            <div>
              <strong>Yours to rewire</strong>
              <p>Rename steps, add branches, change triggers. Nothing here is locked.</p>
            </div>
          </div>
        </section>
      </div>

      {preview ? (
        <div
          className="tpl-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreview(null);
          }}
        >
          <div
            className={`tpl-modal accent-${preview.accent}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tpl-modal-title"
            aria-describedby="tpl-modal-desc"
          >
            <button
              type="button"
              className="tpl-modal-close"
              onClick={() => setPreview(null)}
              aria-label="Close preview"
              autoFocus
            >
              <X size={18} strokeWidth={2.4} aria-hidden="true" />
            </button>

            <div className="tpl-modal-visual">
              <span className="tpl-visual-accent" aria-hidden="true" />
              <span className="tpl-cat-chip">
                <IconForName name={preview.icon} size={13} strokeWidth={2.3} />
                {preview.category}
              </span>
              {preview.featured ? (
                <span className="tpl-pick-chip">
                  <Sparkles size={12} strokeWidth={2.3} aria-hidden="true" />
                  Editor&apos;s pick
                </span>
              ) : null}
              <div className="tpl-modal-flow">
                <MiniFlow nodes={preview.nodes} edges={preview.edges} size="lg" />
              </div>
              <span className="tpl-visual-steps">
                {previewNodeCount} step{previewNodeCount === 1 ? '' : 's'}
                {previewNoteCount > 0 ? ` · ${previewNoteCount} note${previewNoteCount === 1 ? '' : 's'}` : ''}
              </span>
            </div>

            <div className="tpl-modal-body">
              <div className="tpl-modal-heading">
                <p className="section-eyebrow">Blueprint preview</p>
                <h2 id="tpl-modal-title">{preview.name}</h2>
                <p id="tpl-modal-desc" className="tpl-modal-desc">
                  {preview.description}
                </p>
              </div>

              <div className="tpl-modal-steps-wrap">
                <p className="tpl-modal-label">
                  What runs
                  <span>{previewNodeCount} connected steps</span>
                </p>
                <ol className="tpl-modal-steps">
                  {previewFlowNodes.map((node, index) => {
                    const def = getNodeType(node.type);
                    const accent = def?.accent ?? 'ink';
                    return (
                      <li key={node.id} className="tpl-modal-step">
                        <span className="tpl-modal-step-num" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className={`tpl-modal-step-icon mini-accent-${accent}`} aria-hidden="true">
                          <IconForName name={def?.icon ?? 'Boxes'} size={15} strokeWidth={2.3} />
                        </span>
                        <span className="tpl-modal-step-copy">
                          <strong>{node.name}</strong>
                          <small>
                            {def?.label ?? node.type} · {describeNode(node)}
                          </small>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {preview.prompts && preview.prompts.length > 0 ? (
                <div className="tpl-modal-prompts">
                  <span className="tpl-modal-label tpl-modal-label--plain">Try it from the prompt bar</span>
                  <div className="tpl-modal-prompt-chips">
                    {preview.prompts.map((promptText) => (
                      <span key={promptText} className="tpl-modal-prompt-chip">
                        “{promptText}”
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="tpl-modal-foot">
              <button type="button" className="d-btn d-btn--ghost" onClick={() => setPreview(null)}>
                Close
              </button>
              <button
                type="button"
                className="d-btn d-btn--primary"
                onClick={() => void handleUse(preview)}
                disabled={usingId !== null}
              >
                {usingId === preview.id ? (
                  <>
                    <Loader2 className="tpl-spin" size={17} strokeWidth={2.5} aria-hidden="true" />
                    Building…
                  </>
                ) : (
                  <>
                    Use this template
                    <ArrowRight size={17} strokeWidth={2.5} aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
