import type { Workflow } from '../../shared/types';
import {
  exportN8nJson,
  exportTerressamationJson,
  scanExportedSecrets,
  type ExportSecretFinding,
  type WorkflowFileFormat,
} from './n8n';

export type { ExportSecretFinding, WorkflowFileFormat };

export interface PreparedWorkflowExport {
  format: WorkflowFileFormat;
  json: string;
  filename: string;
  warnings: ExportSecretFinding[];
}

export type ExportFilenameStyle = 'builder' | 'card';

/** Short safer stem used by Builder exports (up to 48 characters). */
function builderFileStem(name: string): string {
  const stem = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return stem || 'workflow';
}

/** Turn a workflow name into a safe file name stem for Studio card downloads. */
export function workflowFileStem(name: string): string {
  const stem = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return stem || 'workflow';
}

/**
 * Export a workflow and scan the finished JSON for likely secrets in free text.
 * Pure helper shared by Builder and Studio so every export uses the same scan.
 */
export function prepareWorkflowExport(
  workflow: Workflow,
  format: WorkflowFileFormat = 'terressamation',
  options: { filenameStyle?: ExportFilenameStyle } = {},
): PreparedWorkflowExport {
  const json = format === 'n8n' ? exportN8nJson(workflow) : exportTerressamationJson(workflow);
  const style = options.filenameStyle ?? 'builder';
  const filename =
    style === 'card'
      ? `${workflowFileStem(workflow.name)}.json`
      : `${builderFileStem(workflow.name)}.${format === 'n8n' ? 'n8n' : 'terressamation'}.json`;
  return { format, json, filename, warnings: scanExportedSecrets(json) };
}

/** Trigger a browser download for export JSON that already passed the scan step. */
export function downloadExportFile(json: string, filename: string): void {
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
