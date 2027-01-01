import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { ChevronLeft, GripVertical, LayoutTemplate, Plus, Search, X } from 'lucide-react';
import type { NodeCategory, NodeTypeDef } from '../../shared/types';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  NODE_TYPES,
  matchesNodeSearch,
  registerCustomNodeTypes,
} from '../../shared/catalog';
import { customNodeTypeDef } from '../../shared/custom-nodes';
import { useAppStore } from '../store/appStore';
import { nodeIconFor } from './FlowNode';

interface NodePaletteProps {
  open: boolean;
  onToggle: () => void;
  onAddNode: (type: string) => void;
  onOpenTemplates: () => void;
}

type CategoryFilter = NodeCategory | 'all';

const CATEGORY_FILTERS: CategoryFilter[] = ['all', ...CATEGORY_ORDER];

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * Floating node library. Click adds a node (auto-wiring from the selected
 * node when possible); drag and drop drops it on the canvas at the cursor.
 */
export function NodePalette({ open, onToggle, onAddNode, onOpenTemplates }: NodePaletteProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const searchRef = useRef<HTMLInputElement>(null);
  const focusOnOpenRef = useRef(false);
  const customNodes = useAppStore((state) => state.customNodes);
  const loadCustomNodes = useAppStore((state) => state.loadCustomNodes);

  useEffect(() => {
    void loadCustomNodes();
  }, [loadCustomNodes]);

  const customDefs = useMemo(() => customNodes.map(customNodeTypeDef), [customNodes]);

  useEffect(() => {
    registerCustomNodeTypes(customDefs);
  }, [customDefs]);

  const allDefs = useMemo(() => [...NODE_TYPES, ...customDefs], [customDefs]);

  const filtered = useMemo(
    () => allDefs.filter((def) => matchesNodeSearch(def, query)),
    [allDefs, query],
  );

  const visible = useMemo(
    () => filtered.filter((def) => category === 'all' || def.category === category),
    [filtered, category],
  );

  const groups = useMemo(() => {
    if (category !== 'all') return [{ category, defs: visible }];
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      defs: visible.filter((def) => def.category === cat),
    })).filter((group) => group.defs.length > 0);
  }, [category, visible]);

  // Keyboard shortcuts: N opens/closes the library, / opens it and focuses search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (event.key === 'n' || event.key === 'N') {
        event.preventDefault();
        onToggle();
      } else if (event.key === '/') {
        event.preventDefault();
        focusOnOpenRef.current = true;
        if (open) searchRef.current?.focus();
        else onToggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onToggle]);

  useEffect(() => {
    if (open && focusOnOpenRef.current) {
      focusOnOpenRef.current = false;
      window.setTimeout(() => searchRef.current?.focus(), 30);
    }
  }, [open]);

  if (!open) {
    return (
      <button
        type="button"
        className="palette-reopen"
        onClick={onToggle}
        aria-label="Open node library"
        title="Open node library (N)"
      >
        <span className="palette-reopen-icon" aria-hidden="true">
          <Plus size={16} strokeWidth={2.4} />
        </span>
        <span>Nodes</span>
        <kbd>N</kbd>
      </button>
    );
  }

  const handleDragStart = (event: DragEvent<HTMLDivElement>, def: NodeTypeDef) => {
    event.dataTransfer.setData('application/terressamation-node', def.type);
    event.dataTransfer.setData('text/plain', def.type);
    event.dataTransfer.effectAllowed = 'copyMove';
  };

  const clearSearch = () => {
    setQuery('');
    searchRef.current?.focus();
  };

  return (
    <aside className="node-palette" aria-label="Node library">
      <div className="palette-head">
        <div className="palette-title">
          <span className="palette-kicker">Library</span>
          <h2>Nodes</h2>
          <span className="palette-count">{allDefs.length}</span>
        </div>
        <div className="palette-head-actions">
          <button
            type="button"
            className="palette-tpl-btn"
            onClick={onOpenTemplates}
            aria-label="Browse workflow templates"
            title="Browse workflow templates"
          >
            <LayoutTemplate size={14} aria-hidden="true" />
            <span>Templates</span>
          </button>
          <button
            type="button"
            className="palette-collapse"
            onClick={onToggle}
            aria-label="Collapse node library"
            title="Collapse (N)"
          >
            <ChevronLeft size={16} />
          </button>
        </div>
      </div>

      <div className="palette-search">
        <Search size={15} aria-hidden="true" />
        <input
          ref={searchRef}
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              if (query) setQuery('');
              else event.currentTarget.blur();
            }
          }}
          placeholder="Search by task or name, like email"
          aria-label="Search nodes"
          spellCheck={false}
          autoComplete="off"
        />
        {query ? (
          <button type="button" className="palette-clear" onClick={clearSearch} aria-label="Clear search">
            <X size={13} />
          </button>
        ) : (
          <kbd className="palette-kbd">/</kbd>
        )}
      </div>

      <div className="palette-cats" role="tablist" aria-label="Filter nodes by category">
        {CATEGORY_FILTERS.map((filter) => {
          const label = filter === 'all' ? 'All' : CATEGORY_META[filter].label;
          const count = filter === 'all' ? filtered.length : filtered.filter((d) => d.category === filter).length;
          return (
            <button
              key={filter}
              type="button"
              role="tab"
              aria-selected={category === filter}
              className={`palette-cat ${category === filter ? 'is-active' : ''}`}
              onClick={() => setCategory(filter)}
            >
              {label}
              {query && <span className="palette-cat-count">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="palette-list">
        <p className="palette-cat-help">
          {category === 'all'
            ? 'Tap a node to add it. It connects to the selected step when possible.'
            : CATEGORY_META[category].description}
        </p>
        {groups.length === 0 ? (
          <div className="palette-empty">
            <span className="palette-empty-icon" aria-hidden="true">
              <Search size={18} />
            </span>
            <p>No nodes match “{query}”.</p>
            <button type="button" className="palette-empty-btn" onClick={clearSearch}>
              Clear search
            </button>
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.category} className="palette-group" aria-label={CATEGORY_META[group.category].label}>
              <h3 className="palette-group-title">
                <span className={`palette-group-dot accent-${CATEGORY_META[group.category].accent}`} aria-hidden="true" />
                {CATEGORY_META[group.category].label}
                <span className="palette-group-count">{group.defs.length}</span>
              </h3>
              <div className="palette-items">
                {group.defs.map((def) => {
                  const Icon = nodeIconFor(def.icon);
                  return (
                    <div
                      key={def.type}
                      className={`pal-item accent-${def.accent}`}
                      role="button"
                      tabIndex={0}
                      draggable
                      data-node-type={def.type}
                      title={`Add ${def.label}`}
                      aria-label={`Add ${def.label} node`}
                      onDragStart={(event) => handleDragStart(event, def)}
                      onClick={() => onAddNode(def.type)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onAddNode(def.type);
                        }
                      }}
                    >
                      <span className="pal-item-icon" aria-hidden="true">
                        <Icon size={16} strokeWidth={2.1} />
                      </span>
                      <span className="pal-item-text">
                        <span className="pal-item-name">{def.label}</span>
                        <span className="pal-item-desc">{def.description}</span>
                      </span>
                      <span className="pal-item-grip" aria-hidden="true">
                        <GripVertical size={14} />
                      </span>
                      <span className="pal-item-add" aria-hidden="true">
                        <Plus size={13} strokeWidth={2.5} />
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      <div className="palette-foot">
        <span>Click or tap to add</span>
        <span className="palette-foot-dot" aria-hidden="true" />
        <span className="palette-foot-drag">Drag onto canvas</span>
      </div>
    </aside>
  );
}
