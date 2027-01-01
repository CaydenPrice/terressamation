import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Braces, Check, Copy, ListTree, Table2 } from 'lucide-react';
import { prettyJson } from '../lib/workflow';
import {
  MAX_TABLE_ROWS,
  countSchemaNodes,
  extractRows,
  flattenRows,
  inferSchema,
  type SchemaNode,
} from '../lib/dataView';
import { copyText } from '../builder/inspector/JsonView';
import '../styles/data-views.css';

export type DataViewKind = 'json' | 'table' | 'schema';

export interface DataViewsProps {
  value: unknown;
  /** Human label used for accessible tab/panel/table names. */
  label?: string;
  defaultView?: DataViewKind;
  maxHeight?: number;
  emptyText?: string;
  showCopy?: boolean;
  copyLabel?: string;
  compact?: boolean;
}

const VIEWS: Array<{ id: DataViewKind; label: string; icon: typeof Braces }> = [
  { id: 'json', label: 'JSON', icon: Braces },
  { id: 'table', label: 'Table', icon: Table2 },
  { id: 'schema', label: 'Schema', icon: ListTree },
];

function SchemaBranch({ node, root = false, depth = 0 }: { node: SchemaNode; root?: boolean; depth?: number }) {
  const typeLabel =
    node.type === 'array' ? `array[${node.count ?? 0}]` : node.type;
  return (
    <li className="dv-schema-item">
      <div className="dv-schema-row">
        {node.name !== undefined ? (
          <span className="dv-schema-key">{node.name}</span>
        ) : (
          !root && <span className="dv-schema-key dv-schema-key--index">items</span>
        )}
        <span className={`dv-type dv-type--${node.type}`}>{typeLabel}</span>
        {node.sample !== undefined && <code className="dv-sample">{node.sample}</code>}
        {node.truncated && <span className="dv-schema-more">more fields hidden</span>}
      </div>
      {node.children && node.children.length > 0 && (
        <ul className="dv-schema-children">
          {node.children.map((child, index) => (
            <SchemaBranch
              key={`${child.name ?? 'items'}-${index}`}
              node={child}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function DataViews({
  value,
  label,
  defaultView = 'json',
  maxHeight = 270,
  emptyText = 'Nothing to show yet.',
  showCopy = true,
  copyLabel = 'Copy JSON',
  compact = false,
}: DataViewsProps) {
  const baseId = useId();
  const [view, setView] = useState<DataViewKind>(defaultView);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const tabRefs = useRef<Record<DataViewKind, HTMLButtonElement | null>>({
    json: null,
    table: null,
    schema: null,
  });

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  useEffect(() => {
    setCopied(false);
  }, [value]);

  const baseLabel = label ?? 'Output';
  const jsonText = useMemo(() => (value === undefined ? '' : prettyJson(value)), [value]);
  const hasJson = Boolean(jsonText) && jsonText !== 'undefined';
  const rows = useMemo(() => extractRows(value), [value]);
  const table = useMemo(() => flattenRows(rows), [rows]);
  const schema = useMemo(() => inferSchema(value), [value]);
  const schemaCount = useMemo(() => countSchemaNodes(schema), [schema]);

  const panelId = `${baseId}-panel`;
  const tabId = (kind: DataViewKind) => `${baseId}-tab-${kind}`;

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % VIEWS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + VIEWS.length) % VIEWS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = VIEWS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = VIEWS[nextIndex];
    setView(next.id);
    tabRefs.current[next.id]?.focus();
  }

  async function handleCopy() {
    if (!hasJson) return;
    const ok = await copyText(jsonText);
    if (!ok) return;
    setCopied(true);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1700);
  }

  const totalRows = table.rows.length;
  const shownRows = table.rows.slice(0, MAX_TABLE_ROWS);
  const hiddenRows = totalRows - shownRows.length;
  const hiddenColumns = table.totalColumns - table.columns.length;

  return (
    <div className={`dv${compact ? ' dv--compact' : ''}`}>
      <div className="dv-toolbar">
        <div className="dv-tabs" role="tablist" aria-label={`${baseLabel} view`}>
          {VIEWS.map((item, index) => {
            const Icon = item.icon;
            const selected = view === item.id;
            return (
              <button
                key={item.id}
                ref={(element) => {
                  tabRefs.current[item.id] = element;
                }}
                type="button"
                role="tab"
                id={tabId(item.id)}
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                className={`dv-tab${selected ? ' is-active' : ''}`}
                onClick={() => setView(item.id)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                <Icon size={12} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
        {showCopy && view === 'json' && hasJson && (
          <button
            type="button"
            className={`dv-copy${copied ? ' is-copied' : ''}`}
            onClick={() => void handleCopy()}
            aria-label={copied ? 'Copied' : copyLabel}
            title={copied ? 'Copied' : copyLabel}
          >
            {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            <span aria-live="polite">{copied ? 'Copied' : copyLabel}</span>
          </button>
        )}
      </div>

      <div
        className="dv-panel"
        role="tabpanel"
        id={panelId}
        aria-labelledby={tabId(view)}
      >
        {view === 'json' && (
          hasJson ? (
            <pre
              className="dv-json-pre"
              style={{ maxHeight }}
              tabIndex={0}
              aria-label={`${baseLabel} JSON`}
            >
              {jsonText}
            </pre>
          ) : (
            <div className="dv-empty">{emptyText}</div>
          )
        )}

        {view === 'table' && (
          table.columns.length === 0 || totalRows === 0 ? (
            <div className="dv-empty">
              {totalRows === 0 ? 'No table rows to show.' : 'No columns to show.'}
            </div>
          ) : (
            <>
              <div className="dv-table-wrap" style={{ maxHeight }} tabIndex={0} role="region" aria-label={`${baseLabel} table`}>
                <table className="dv-table">
                  <caption className="dv-sr-only">
                    {baseLabel} table with {totalRows} row{totalRows === 1 ? '' : 's'} and {table.totalColumns} column
                    {table.totalColumns === 1 ? '' : 's'}
                  </caption>
                  <thead>
                    <tr>
                      {table.columns.map((column) => (
                        <th key={column} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shownRows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {table.columns.map((column) => {
                          const cell = row[column] ?? '';
                          return (
                            <td key={column} title={cell.length > 48 ? cell : undefined}>
                              {cell.length > 0 ? cell : <span className="dv-cell-empty">—</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="dv-note">
                {totalRows} row{totalRows === 1 ? '' : 's'} · {table.totalColumns} column
                {table.totalColumns === 1 ? '' : 's'}
                {hiddenRows > 0 ? ` · showing first ${MAX_TABLE_ROWS} rows` : ''}
                {hiddenColumns > 0 ? ` · showing first ${table.columns.length} columns` : ''}
              </p>
            </>
          )
        )}

        {view === 'schema' && (
          rows.length === 0 && !hasJson ? (
            <div className="dv-empty">{emptyText}</div>
          ) : (
            <>
              <div className="dv-schema-box" style={{ maxHeight }} tabIndex={0} aria-label={`${baseLabel} schema`}>
                <ul className="dv-schema-tree" aria-label={`${baseLabel} fields`}>
                  <SchemaBranch node={schema} root />
                </ul>
              </div>
              <p className="dv-note">
                {schemaCount} schema node{schemaCount === 1 ? '' : 's'} · built from this output
              </p>
            </>
          )
        )}
      </div>
    </div>
  );
}
