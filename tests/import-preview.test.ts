import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { previewImportedWorkflow } from '../src/lib/importPreview';
import { importWorkflowJson, type ImportedWorkflow } from '../src/lib/n8n';

function imported(overrides: Partial<ImportedWorkflow> = {}): ImportedWorkflow {
  return {
    source: 'terressamation',
    warnings: [],
    workflow: {
      name: 'Sample flow',
      description: 'A short description',
      nodes: [
        {
          id: 'n1',
          type: 'trigger.manual',
          name: 'Start',
          position: { x: 0, y: 0 },
          config: {},
        },
        {
          id: 'n2',
          type: 'core.code',
          name: 'Run JS',
          position: { x: 200, y: 0 },
          config: { code: 'return [];' },
        },
        {
          id: 'n3',
          type: 'core.code',
          name: '',
          position: { x: 400, y: 0 },
          config: { code: 'return [];' },
        },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    },
    ...overrides,
  };
}

describe('previewImportedWorkflow', () => {
  it('summarizes a Terressamation import with Code steps and warnings', () => {
    const preview = previewImportedWorkflow(
      imported({ warnings: ['Unsupported node skipped.', '   ', '', 'Another note.'] }),
      '  my-flow.json  ',
    );
    expect(preview.sourceKind).toBe('terressamation');
    expect(preview.sourceLabel).toBe('Terressamation workflow');
    expect(preview.fileName).toBe('my-flow.json');
    expect(preview.name).toBe('Sample flow');
    expect(preview.description).toBe('A short description');
    expect(preview.nodeCount).toBe(3);
    expect(preview.edgeCount).toBe(1);
    expect(preview.triggerCount).toBe(1);
    expect(preview.warnings).toEqual(['Unsupported node skipped.', 'Another note.']);
    expect(preview.warningCount).toBe(2);
    expect(preview.hasWarnings).toBe(true);
    expect(preview.codeNames).toEqual(['Run JS', 'Code step 3']);
    expect(preview.hasCode).toBe(true);
  });

  it('handles a clean n8n import with no Code steps or warnings', () => {
    const preview = previewImportedWorkflow(
      imported({
        source: 'n8n',
        workflow: {
          name: 'Clean n8n flow',
          nodes: [
            {
              id: 'n1',
              type: 'trigger.manual',
              name: 'Manual',
              position: { x: 0, y: 0 },
              config: {},
            },
          ],
          edges: [],
        },
      }),
      null,
    );
    expect(preview.sourceLabel).toBe('n8n workflow');
    expect(preview.fileName).toBeNull();
    expect(preview.nodeCount).toBe(1);
    expect(preview.edgeCount).toBe(0);
    expect(preview.triggerCount).toBe(1);
    expect(preview.hasCode).toBe(false);
    expect(preview.hasWarnings).toBe(false);
    expect(preview.codeNames).toEqual([]);
    expect(preview.warningCount).toBe(0);
  });

  it('falls back safely for unknown sources and missing fields', () => {
    const preview = previewImportedWorkflow({
      source: 'unknown',
      warnings: [],
      workflow: { name: '' },
    });
    expect(preview.sourceKind).toBe('unknown');
    expect(preview.sourceLabel).toBe('Workflow (unknown source)');
    expect(preview.name).toBe('Untitled workflow');
    expect(preview.description).toBe('');
    expect(preview.nodeCount).toBe(0);
    expect(preview.edgeCount).toBe(0);
    expect(preview.triggerCount).toBe(0);
    expect(preview.hasCode).toBe(false);
    expect(preview.hasWarnings).toBe(false);
  });

  it('previews a real parsed Terressamation file with skipped nodes', () => {
    const raw = JSON.stringify({
      format: 'terressamation',
      version: 1,
      workflow: {
        name: 'Parsed flow',
        description: 'Parsed description',
        nodes: [
          { id: 'n1', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} },
          { id: 'n2', type: 'core.code', name: 'Transform', position: { x: 200, y: 0 }, config: { code: 'return [];' } },
          { id: 'n3', type: 'missing.node', name: 'Mystery', position: { x: 400, y: 0 }, config: {} },
        ],
        edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
      },
    });
    const parsed = importWorkflowJson(raw);
    const preview = previewImportedWorkflow(parsed, 'export.json');
    expect(preview.sourceLabel).toBe('Terressamation workflow');
    expect(preview.name).toBe('Parsed flow');
    expect(preview.nodeCount).toBe(2);
    expect(preview.edgeCount).toBe(1);
    expect(preview.codeNames).toEqual(['Transform']);
    expect(preview.hasCode).toBe(true);
    expect(preview.hasWarnings).toBe(true);
    expect(preview.warnings.join(' ')).toMatch(/Mystery.*skipped/);
  });

  it('previews a real parsed n8n file', () => {
    const raw = JSON.stringify({
      name: 'n8n sample',
      nodes: [
        {
          parameters: {},
          id: 'n1',
          name: 'Start',
          type: 'n8n-nodes-base.manualTrigger',
          typeVersion: 1,
          position: [0, 0],
        },
        {
          parameters: {},
          id: 'n2',
          name: 'Mystery step',
          type: 'n8n-nodes-base.totallyUnknownNode',
          typeVersion: 1,
          position: [200, 0],
        },
      ],
      connections: {},
      settings: { executionOrder: 'v1' },
      pinData: {},
      active: false,
      meta: { templateCredsSetupCompleted: false },
    });
    const parsed = importWorkflowJson(raw);
    const preview = previewImportedWorkflow(parsed, 'n8n.json');
    expect(preview.sourceLabel).toBe('n8n workflow');
    expect(preview.name).toBe('n8n sample');
    expect(preview.nodeCount).toBe(1);
    expect(preview.triggerCount).toBe(1);
    expect(preview.hasWarnings).toBe(true);
    expect(preview.warnings.length).toBe(1);
    expect(preview.hasCode).toBe(false);
  });
});

describe('version diff and import preview UI wiring', () => {
  const topbar = fs.readFileSync(path.resolve('src/builder/BuilderTopbar.tsx'), 'utf8');
  const diffModal = fs.readFileSync(path.resolve('src/builder/VersionDiffModal.tsx'), 'utf8');
  const importButton = fs.readFileSync(path.resolve('src/components/ImportWorkflowButton.tsx'), 'utf8');

  it('wires Compare into the versions list and a diff modal in the builder topbar', () => {
    expect(topbar).toContain("import { VersionDiffModal } from './VersionDiffModal'");
    expect(topbar).toContain('tb-version-compare');
    expect(topbar).toContain('Compare');
    expect(topbar).toContain('api.getVersion(workflow.id, version.id)');
    expect(topbar).toContain('openDiff(version)');
    expect(topbar).toContain('restoreFromDiff');
    expect(topbar).toContain('<VersionDiffModal');
    expect(topbar).toContain('onRestore={restoreFromDiff}');
    // Existing features stay wired.
    expect(topbar).toContain('LintPanel');
    expect(topbar).toContain('Fix these issues before publishing?');
    expect(topbar).toContain('restoreVersion(version)');
  });

  it('renders a clear diff summary, restore confirm, and loading/error states', () => {
    expect(diffModal).toContain('diffWorkflows(versionData.workflow, workflow)');
    expect(diffModal).toContain('No differences');
    expect(diffModal).toContain('Restore this version');
    expect(diffModal).toContain('Confirm restore');
    expect(diffModal).toContain('Restore this version?');
    expect(diffModal).toContain('Loading version');
    expect(diffModal).toContain('Try again');
    expect(diffModal).toContain('formatDiffValue(change.before, change.hidden)');
    expect(diffModal).toContain('aria-label="Change summary"');
  });

  it('shows an import preview before importing and keeps the Code trust step', () => {
    expect(importButton).toContain('previewImportedWorkflow(imported, file.name)');
    expect(importButton).toContain('setPendingImport({ imported, preview })');
    expect(importButton).toContain('Check before importing');
    expect(importButton).toContain('Nothing is imported until you confirm.');
    expect(importButton).toContain('Skipped or changed');
    expect(importButton).toContain('This workflow contains Code steps');
    expect(importButton).toContain('I trust this workflow, import it');
    expect(importButton).toContain('Import workflow');
    expect(importButton).toContain('Only import workflows from people you trust.');
    expect(importButton).toContain('const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024;');
    expect(importButton).toContain('That file is too large (maximum 2 MB).');
    expect(importButton).toContain('confirmPendingImport');
    // The file is never applied directly after parsing.
    expect(importButton).not.toContain('const codeNames = codeNodeNames(imported);');
  });
});
