import type { Workflow } from '../../shared/types';
import { exportTerressamationJson } from './n8n';

/** Turn a workflow name into a safe file name stem. */
export function workflowFileStem(name: string): string {
  const stem = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return stem || 'workflow';
}

/** Download one workflow as a Terressamation JSON file. */
export function downloadWorkflowFile(workflow: Workflow): void {
  const text = exportTerressamationJson(workflow);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${workflowFileStem(workflow.name)}.json`;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
