import type { ImportedWorkflow } from './n8n';
import { getNodeType } from '../../shared/catalog';

export type ImportSourceKind = 'terressamation' | 'n8n' | 'unknown';

export interface ImportPreview {
  sourceKind: ImportSourceKind;
  sourceLabel: string;
  fileName: string | null;
  name: string;
  description: string;
  nodeCount: number;
  edgeCount: number;
  triggerCount: number;
  warnings: string[];
  warningCount: number;
  codeNames: string[];
  hasCode: boolean;
  hasWarnings: boolean;
}

const SOURCE_LABELS: Record<ImportSourceKind, string> = {
  terressamation: 'Terressamation workflow',
  n8n: 'n8n workflow',
  unknown: 'Workflow (unknown source)',
};

function sourceKindOf(source: ImportedWorkflow['source']): ImportSourceKind {
  if (source === 'terressamation') return 'terressamation';
  if (source === 'n8n') return 'n8n';
  return 'unknown';
}

/**
 * Summarize a parsed import for the confirmation preview.
 * This never mutates the imported workflow and does not apply it.
 */
export function previewImportedWorkflow(
  imported: ImportedWorkflow,
  fileName?: string | null,
): ImportPreview {
  const workflow = imported.workflow ?? {};
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  const edges = Array.isArray(workflow.edges) ? workflow.edges : [];
  const warnings = Array.isArray(imported.warnings)
    ? imported.warnings.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    : [];

  let triggerCount = 0;
  const codeNames: string[] = [];
  nodes.forEach((node, index) => {
    if (!node || typeof node !== 'object') return;
    const type = typeof node.type === 'string' ? node.type : '';
    const def = type ? getNodeType(type) : undefined;
    if (def?.trigger || type.startsWith('trigger.')) triggerCount += 1;
    if (type === 'core.code') {
      const name =
        typeof node.name === 'string' && node.name.trim() ? node.name.trim() : `Code step ${index + 1}`;
      codeNames.push(name);
    }
  });

  const kind = sourceKindOf(imported.source);
  const trimmedFileName = typeof fileName === 'string' && fileName.trim() ? fileName.trim() : null;
  const name = typeof workflow.name === 'string' && workflow.name.trim() ? workflow.name.trim() : 'Untitled workflow';
  const description = typeof workflow.description === 'string' ? workflow.description.trim() : '';

  return {
    sourceKind: kind,
    sourceLabel: SOURCE_LABELS[kind],
    fileName: trimmedFileName,
    name,
    description,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    triggerCount,
    warnings,
    warningCount: warnings.length,
    codeNames,
    hasCode: codeNames.length > 0,
    hasWarnings: warnings.length > 0,
  };
}
